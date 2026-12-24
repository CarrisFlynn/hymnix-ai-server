/** Sidechat HTML export probe: the panel export button writes the side conversation as HTML. */
import { _electron as electron } from "@playwright/test";
import { mkdtempSync, rmSync, existsSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
const profile = mkdtempSync(resolve(tmpdir(), "hx-sidechat-export-probe-"));
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ args: ["--user-data-dir=" + profile, "."], cwd: resolve(process.cwd()), env });
const problems = [];
try {
  const win = await app.firstWindow();
  await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 90000 });
  await win.evaluate(() => { localStorage.setItem("hymnix.welcome", "1"); localStorage.setItem("hymnix.whatsNew", "99.99.99"); localStorage.setItem("hymnix.lang", "zh"); localStorage.setItem("hymnix.surface", "orbit"); });
  await win.reload(); await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 90000 }); await win.waitForTimeout(350);
  await win.evaluate(() => window.__hymnixDev.dismissOverlays());
  await win.locator(".side-chat-launch").first().click();
  await win.waitForSelector(".side-chat-body", { timeout: 5000 }); await win.waitForTimeout(200);
  await win.evaluate(() => window.__hymnixDev.mockSideTurns([{ text: "side export reply" }]));
  const composer = win.locator(".side-composer textarea").first();
  await composer.fill("hello side export"); await composer.press("Enter");
  await win.waitForFunction(() => [...document.querySelectorAll(".side-bubble.assistant")].some((n) => (n.textContent || "").includes("side export reply")), null, { timeout: 12000 }).catch(() => problems.push("sidechat reply did not arrive"));
  const exportButton = win.locator(".side-panel-export").first();
  if (!(await exportButton.count())) problems.push("side panel export button missing");
  else await exportButton.click();
  await win.waitForTimeout(1200);
  const dir = resolve(profile, "exports");
  const files = existsSync(dir) ? readdirSync(dir) : [];
  const htmlFile = files.find((name) => name.endsWith(".html")) || "";
  const text = htmlFile ? readFileSync(resolve(dir, htmlFile), "utf8") : "";
  if (!htmlFile) problems.push("no sidechat html file written: " + files.join(","));
  if (!text.startsWith("<!doctype html>")) problems.push("sidechat html missing doctype");
  if (!text.includes("hello side export")) problems.push("sidechat html missing user message");
  if (!text.includes("side export reply")) problems.push("sidechat html missing assistant reply");
  if (!text.includes('class="msg user"') || !text.includes('class="msg assistant"')) problems.push("sidechat html missing message articles");
} finally { try { await app.close(); } catch {} rmSync(profile, { recursive: true, force: true }); }
if (problems.length) { console.log("FAIL: sidechat export probe (" + problems.length + ")"); for (const p of problems) console.log("  " + p); process.exitCode = 1; }
else console.log("PASS: sidechat panel exports its own conversation as HTML");
