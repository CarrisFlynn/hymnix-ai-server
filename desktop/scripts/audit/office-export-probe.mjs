/** Office export probe: slash commands export the current conversation to DOCX/PPTX/XLSX and preview it. */
import { _electron as electron } from "@playwright/test";
import { mkdtempSync, rmSync, existsSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
const profile = mkdtempSync(resolve(tmpdir(), "hx-office-export-probe-"));
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ args: ["--user-data-dir=" + profile, "."], cwd: resolve(process.cwd()), env });
const problems = [];
const files = [];
try {
  const win = await app.firstWindow();
  await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 90000 });
  await win.evaluate(() => { localStorage.setItem("hymnix.welcome", "1"); localStorage.setItem("hymnix.whatsNew", "99.99.99"); localStorage.setItem("hymnix.lang", "zh"); localStorage.setItem("hymnix.surface", "orbit"); });
  await win.reload(); await win.waitForFunction(() => Boolean(window.__hymnixDev), null, { timeout: 90000 }); await win.waitForTimeout(350);
  const now = new Date().toISOString();
  await win.evaluate((iso) => window.__hymnixDev.seedSessions([{ id: "office-export-session", name: "Office Export Probe", createdAt: iso, updatedAt: iso, count: 2, model: "deepseek-chat", draft: "", pinned: false, messages: [{ role: "user", content: "Hello export paragraph", at: iso }, { role: "assistant", content: "Reply text for slides", at: iso }] }]), now);
  await win.waitForTimeout(300);
  const sessionRow = win.locator(".side-session").filter({ hasText: /Office Export Probe/ }).first();
  if (!(await sessionRow.count())) problems.push("seeded session row missing");
  await sessionRow.click(); await win.waitForTimeout(350);
  const composer = win.locator('textarea[aria-label="消息"]').first();
  if (!(await win.locator("body").innerText()).includes("Hello export paragraph")) problems.push("seeded messages not loaded");
  const root = await win.evaluate(() => window.hymnix.workspace.current());
  const base = String(root?.effective || root?.path || "").replace(/[\\/]+$/, "");
  const send = async (command) => {
    await composer.fill(command);
    await composer.press("Enter");
    await win.waitForSelector(".office-preview-dialog", { timeout: 15000 });
    await win.waitForTimeout(400);
    const text = await win.locator(".office-preview-body").innerText();
    await win.locator(".office-preview-head button").click();
    await win.waitForTimeout(200);
    return text;
  };
  const docx = await send("/docx office-export-probe.docx");
  if (!docx.includes("Hello export paragraph") || !docx.includes("Reply text for slides")) problems.push("docx export preview missing messages: " + docx.slice(0, 120));
  await composer.fill("/docx office-export-probe.docx"); await composer.press("Enter"); await win.waitForTimeout(700);
  if (await win.locator(".office-preview-dialog").count()) problems.push("duplicate export should not open preview");
  const existsToast = await win.locator(".toast").innerText().catch(() => "");
  if (!/存在|already exists|EXISTS/i.test(existsToast)) problems.push("missing already-exists feedback: " + existsToast.slice(0, 120));
  const docxOverwrite = await send("/docx --overwrite office-export-probe.docx");
  if (!docxOverwrite.includes("Hello export paragraph")) problems.push("overwrite export preview missing messages");
  const pptx = await send("/pptx office-export-probe.pptx");
  if (!pptx.includes("Hello export paragraph") && !pptx.includes("Reply text for slides")) problems.push("pptx export preview missing slide text: " + pptx.slice(0, 120));
  const xlsx = await send("/xlsx office-export-probe.xlsx");
  if (!xlsx.includes("Hello export paragraph") || !xlsx.includes("Reply text for slides")) problems.push("xlsx export preview missing cells: " + xlsx.slice(0, 120));
  for (const name of ["office-export-probe.docx", "office-export-probe.pptx", "office-export-probe.xlsx"]) {
    const full = base ? resolve(base, name) : resolve(process.cwd(), name);
    files.push(full);
    if (!existsSync(full)) problems.push("exported file missing: " + full);
  }
} finally { try { await app.close(); } catch {} rmSync(profile, { recursive: true, force: true }); for (const full of files) { try { if (existsSync(full)) unlinkSync(full); } catch {} } }
if (problems.length) { console.log("FAIL: office export probe (" + problems.length + ")"); for (const p of problems) console.log("  " + p); process.exitCode = 1; }
else console.log("PASS: /docx /pptx /xlsx export the conversation, open previews, and clean up");
