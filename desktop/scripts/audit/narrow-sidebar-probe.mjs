/** Narrow window probe: at 800px the full 248px sidebar stays visible with all ten entries and never overlaps main. */
import { _electron as electron } from "@playwright/test";
import { mkdtempSync, rmSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
const profile = mkdtempSync(resolve(tmpdir(), "hx-narrow-sidebar-probe-"));
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ args: ["--user-data-dir=" + profile, "."], cwd: resolve(process.cwd()), env });
const problems = [];
try {
  const win = await app.firstWindow();
  await win.waitForSelector(".side", { timeout: 90000 });
  await app.evaluate(({ BrowserWindow }) => { const target = BrowserWindow.getAllWindows()[0]; if (target) target.setSize(800, 720); });
  await win.evaluate(() => { localStorage.setItem("hymnix.welcome", "1"); localStorage.setItem("hymnix.whatsNew", "99.99.99"); localStorage.setItem("hymnix.lang", "zh"); localStorage.setItem("hymnix.surface", "orbit"); });
  await win.reload(); await win.waitForSelector(".chat-landing-head", { timeout: 90000 }); await win.waitForTimeout(450);
  const metrics = await win.evaluate(() => {
    const side = document.querySelector(".side")?.getBoundingClientRect();
    const main = document.querySelector(".main")?.getBoundingClientRect();
    const rows = [...document.querySelectorAll(".side-nav .side-row")];
    const sessions = document.querySelector(".side-sessions");
    const head = document.querySelector(".chat-landing-head")?.getBoundingClientRect();
    return { sideW: side?.width || 0, sideRight: side?.right || 0, mainLeft: main?.left || 0, mainW: main?.width || 0, rows: rows.length, visibleRows: rows.filter((r) => r.getBoundingClientRect().height > 0 && r.getBoundingClientRect().width > 0).length, sessionsVisible: Boolean(sessions && sessions.getBoundingClientRect().height > 0 && getComputedStyle(sessions).display !== "none"), headVisible: Boolean(head && head.width > 0), innerW: window.innerWidth };
  });
  if (metrics.sideW < 236 || metrics.sideW > 260) problems.push("sidebar width " + metrics.sideW);
  if (metrics.rows !== 10 || metrics.visibleRows !== 10) problems.push("expected 10 visible nav rows, got " + metrics.visibleRows + "/" + metrics.rows);
  if (!metrics.sessionsVisible) problems.push("sessions panel hidden at narrow width");
  if (!metrics.headVisible) problems.push("landing heading not visible");
  if (metrics.sideRight > metrics.mainLeft + 1) problems.push("sidebar overlaps main: sideRight=" + metrics.sideRight + " mainLeft=" + metrics.mainLeft);
  const before = metrics;
  await win.locator(".side").hover(); await win.waitForTimeout(250);
  const afterHover = await win.locator(".side").evaluate((el) => { const r = el.getBoundingClientRect(); return { width: r.width, right: r.right, mainLeft: document.querySelector(".main")?.getBoundingClientRect().left || 0 }; });
  if (Math.abs(afterHover.width - before.sideW) > 2) problems.push("sidebar changed width on hover: " + afterHover.width);
  if (afterHover.right > afterHover.mainLeft + 1) problems.push("hover overlaps main");
  await win.screenshot({ path: resolve(process.cwd(), "..", "docs", "redesign-1.7.0", "orbit-narrow-sidebar.png") });
  console.log("narrow metrics " + JSON.stringify({ ...metrics, afterHover }));
} finally { try { await app.close(); } catch {} rmSync(profile, { recursive: true, force: true }); }
if (problems.length) { console.log("FAIL: narrow sidebar probe (" + problems.length + ")"); for (const p of problems) console.log("  " + p); process.exitCode = 1; }
else console.log("PASS: 800px window keeps a full 248px sidebar with all ten entries and no overlap");
