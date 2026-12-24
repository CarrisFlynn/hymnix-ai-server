/** HTML export probe: /html writes a self-contained HTML page for the current conversation. */
import { _electron as electron } from "@playwright/test";
import { mkdtempSync, rmSync, existsSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
const profile = mkdtempSync(resolve(tmpdir(), "hx-html-export-probe-"));
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ args: ["--user-data-dir=" + profile, "."], cwd: resolve(process.cwd()), env });
const problems = [];
try {
  const win = await app.firstWindow();
  await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 90000 });
  await win.evaluate(() => { localStorage.setItem("hymnix.welcome", "1"); localStorage.setItem("hymnix.whatsNew", "99.99.99"); localStorage.setItem("hymnix.lang", "zh"); localStorage.setItem("hymnix.surface", "orbit"); });
  await win.reload(); await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 90000 }); await win.waitForTimeout(350);
  const now = new Date().toISOString();
  await win.evaluate((iso) => window.__hymnixDev.seedSessions([{ id: "html-export-session", name: "HTML Export Probe", createdAt: iso, updatedAt: iso, count: 2, model: "deepseek-chat", draft: "", pinned: false, messages: [{ role: "user", content: "Hello html paragraph", at: iso }, { role: "assistant", content: "Reply with <tag> and **bold**", at: iso }] }]), now);
  await win.waitForTimeout(300);
  const row = win.locator(".side-session").filter({ hasText: /HTML Export Probe/ }).first();
  if (!(await row.count())) problems.push("seeded session row missing");
  await row.click(); await win.waitForTimeout(350);
  const composer = win.locator('textarea[aria-label="消息"]').first();
  if (!(await composer.count())) problems.push("composer missing");
  await composer.fill("/html probe-report"); await composer.press("Enter"); await win.waitForTimeout(1500);
  const dir = resolve(profile, "exports");
  const files = existsSync(dir) ? readdirSync(dir) : [];
  const htmlFile = files.find((name) => name.endsWith(".html")) || "";
  if (!htmlFile.startsWith("probe-report-")) problems.push("custom html filename not used: " + htmlFile);
  const text = htmlFile ? readFileSync(resolve(dir, htmlFile), "utf8") : "";
  if (!htmlFile) problems.push("no .html export file written: " + files.join(","));
  if (!text.startsWith("<!doctype html>")) problems.push("html export missing doctype");
  if (!text.includes("<title>HTML Export Probe</title>")) problems.push("html export missing title");
  if (!text.includes("Hello html paragraph")) problems.push("html export missing user message");
  if (!text.includes("Reply with &lt;tag&gt; and <strong>bold</strong>")) problems.push("html export missing escaped assistant reply");
  if (!text.includes('class="msg user"') || !text.includes('class="msg assistant"')) problems.push("html export missing message articles");
  if (files.filter((name) => name.endsWith(".md")).length !== 0) problems.push("html command also wrote markdown");
  await composer.fill("/export probe-md"); await composer.press("Enter"); await win.waitForTimeout(1500);
  const after = existsSync(dir) ? readdirSync(dir) : [];
  const mdFile = after.find((name) => name.startsWith("probe-md-") && name.endsWith(".md")) || "";
  if (!mdFile) problems.push("custom markdown filename not used: " + after.join(","));
  const md = mdFile ? readFileSync(resolve(dir, mdFile), "utf8") : "";
  if (!md.startsWith("# HTML Export Probe")) problems.push("markdown export missing session title");
  if (!md.includes("Hello html paragraph")) problems.push("markdown export missing user message");
  await win.evaluate(() => { window.__hymnixCopied = ""; Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (text) => { window.__hymnixCopied = text; } } }); });
  await composer.fill("/copy"); await composer.press("Enter"); await win.waitForTimeout(300);
  const copied = await win.evaluate(() => window.__hymnixCopied);
  if (copied !== "Reply with <tag> and **bold**") problems.push("slash /copy did not copy the last assistant reply: " + JSON.stringify(copied));
} finally { try { await app.close(); } catch {} rmSync(profile, { recursive: true, force: true }); }
if (problems.length) { console.log("FAIL: html export probe (" + problems.length + ")"); for (const p of problems) console.log("  " + p); process.exitCode = 1; }
else console.log("PASS: /html exports a self-contained escaped HTML page");
